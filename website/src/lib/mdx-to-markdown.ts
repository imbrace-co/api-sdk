// Turns a docs page's MDX body into plain Markdown for the `.md` copy of the
// page (https://engineer.imbrace.co/<path>.md), which AI tools and llms.txt
// link to. Generated at build time from the same source as the HTML page, so
// the two cannot drift apart.
//
// Starlight components become their nearest Markdown equivalent: a tab becomes
// a bold label above its content, an aside a blockquote, a link card a link.
// Imports and JSX expressions are dropped. Internal links point at the `.md`
// copy of the target page.

import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkMdx from 'remark-mdx'
import remarkGfm from 'remark-gfm'
import remarkStringify from 'remark-stringify'
import type { Root, RootContent, PhrasingContent, Link } from 'mdast'

type Attrs = Record<string, string>

interface JsxNode {
  type: 'mdxJsxFlowElement' | 'mdxJsxTextElement'
  name: string | null
  attributes: Array<{ type: string; name?: string; value?: unknown }>
  children: RootContent[]
}

const ASIDE_LABEL: Record<string, string> = {
  note: 'Note',
  tip: 'Tip',
  caution: 'Caution',
  danger: 'Danger',
}

function attrs(node: JsxNode): Attrs {
  const out: Attrs = {}
  for (const a of node.attributes) {
    if (a.type === 'mdxJsxAttribute' && a.name && typeof a.value === 'string') out[a.name] = a.value
  }
  return out
}

const text = (value: string): PhrasingContent => ({ type: 'text', value })
const strong = (value: string): PhrasingContent => ({ type: 'strong', children: [text(value)] })
const paragraph = (children: PhrasingContent[]): RootContent => ({ type: 'paragraph', children })

// Same rule as rehypeLocalizeLinks in astro.config.mjs: a translated page's
// root-relative link into a docs section stays in the page's locale.
const DOC_SECTIONS = ['learn', 'getting-started', 'install', 'mcp', 'cli', 'sdk', 'reference', 'guides']

/**
 * `/sdk/overview/#x` -> `/sdk/overview.md#x`; `sdk/overview/` (relative, as on the home page) -> `/sdk/overview.md`.
 * With a `locale`, `/sdk/overview/` -> `/<locale>/sdk/overview.md`.
 */
export function toMarkdownHref(href: string, locale?: string): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('#') || href.startsWith('//')) return href
  const [pathPart, hash] = href.split('#', 2)
  let path = pathPart.startsWith('/') ? pathPart : `/${pathPart}`
  if (locale && DOC_SECTIONS.includes(path.split(/[/?]/)[1])) path = `/${locale}${path}`
  // Files (images, downloads, .md, .txt) keep their address.
  if (/\.[a-z0-9]+$/i.test(path)) return href.startsWith('/') ? href : path + (hash ? `#${hash}` : '')
  path = path.replace(/\/+$/, '')
  // Folder index pages (/, /vi/, /zh-cn/learn/, …) are served as <folder>/index.md.
  const isFolderIndex = /^(?:\/(?:vi|zh-cn|zh-tw))?(?:\/learn)?$/.test(path)
  const md = isFolderIndex ? `${path}/index.md` : `${path}.md`
  return hash ? `${md}#${hash}` : md
}

/** Replace a JSX element with the Markdown nodes that carry the same content. */
function convertElement(node: JsxNode, locale?: string): RootContent[] {
  const a = attrs(node)
  const kids = node.children
  switch (node.name) {
    case 'TabItem':
      return [paragraph([strong(a.label ?? '')]), ...kids]
    case 'Card':
      return [paragraph([strong(a.title ?? '')]), ...kids]
    case 'LinkCard':
      return [
        paragraph([
          { type: 'link', url: toMarkdownHref(a.href ?? '', locale), children: [text(a.title ?? a.href ?? '')] } as Link,
          ...(a.description ? [text(` — ${a.description}`)] : []),
        ]),
      ]
    case 'Aside': {
      const label = a.title ?? ASIDE_LABEL[a.type ?? 'note'] ?? 'Note'
      const [first, ...rest] = kids
      const lead: RootContent[] =
        first && first.type === 'paragraph'
          ? [{ ...first, children: [strong(`${label}:`), text(' '), ...first.children] }, ...rest]
          : [paragraph([strong(`${label}:`)]), ...kids]
      return [{ type: 'blockquote', children: lead as any }]
    }
    case 'AgentSkill': {
      const prompt = `${a.promptBefore ?? ''} https://engineer.imbrace.co/skill.md ${a.promptAfter ?? ''}`.trim()
      return [
        { type: 'heading', depth: 2, children: [text([a.titleTop, a.titleBottom].filter(Boolean).join(' '))] },
        ...(a.intro ? [paragraph([text(a.intro)])] : []),
        paragraph([strong('Prompt for your coding agent:'), text(' '), { type: 'inlineCode', value: prompt }]),
        ...(a.detail ? [paragraph([text(a.detail)])] : []),
        ...(a.hint ? [paragraph([text(a.hint)])] : []),
      ]
    }
    default:
      // Layout wrappers (Tabs, CardGrid, Steps, div, span, …): keep the content only.
      return kids
  }
}

function transform(children: RootContent[], locale?: string): RootContent[] {
  const out: RootContent[] = []
  for (const child of children) {
    const t = child.type as string
    if (t === 'mdxjsEsm' || t === 'mdxFlowExpression' || t === 'mdxTextExpression') continue
    if (t === 'mdxJsxFlowElement' || t === 'mdxJsxTextElement') {
      out.push(...transform(convertElement(child as unknown as JsxNode, locale), locale))
      continue
    }
    if (child.type === 'link') child.url = toMarkdownHref(child.url, locale)
    if ('children' in child && Array.isArray(child.children)) {
      ;(child as { children: RootContent[] }).children = transform(child.children as RootContent[], locale)
    }
    out.push(child)
  }
  return out
}

const parser = unified().use(remarkParse).use(remarkMdx).use(remarkGfm)
const printer = unified().use(remarkGfm).use(remarkStringify, { bullet: '-', fences: true, rule: '-' })

export function mdxToMarkdown(body: string, title: string, description?: string, locale?: string): string {
  const tree = parser.parse(body) as Root
  tree.children = transform(tree.children, locale)
  const header = `# ${title}\n\n${description ? `> ${description}\n\n` : ''}`
  return header + printer.stringify(tree as any)
}
