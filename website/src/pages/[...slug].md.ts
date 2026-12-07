// Serves the plain Markdown copy of every docs page at `<page path>.md`
// (e.g. /sdk/overview.md, /index.md, /vi/sdk/overview.md), generated from the
// page's own MDX at build time. See src/lib/mdx-to-markdown.ts.
//
// /learn/ is left out: its Markdown copies are generated separately and live
// in public/learn/ (and public/<locale>/learn/).

import type { APIRoute, GetStaticPaths } from 'astro'
import { getCollection, type CollectionEntry } from 'astro:content'
import { mdxToMarkdown } from '../lib/mdx-to-markdown'

const LOCALES = ['vi', 'zh-cn', 'zh-tw']
const isLearn = (slug: string) => /^(?:[a-z]{2}(?:-[a-z]{2})?\/)?learn(?:\/|$)/.test(slug)

export const getStaticPaths: GetStaticPaths = async () => {
  const entries = await getCollection('docs', (e) => !isLearn(e.slug))
  return entries.map((entry) => {
    // A folder's index page (e.g. vi/index.mdx, slug "vi") is served as vi/index.md, like the root /index.md.
    const isFolderIndex = /(?:^|\/)index\.mdx?$/.test(entry.id) && !entry.slug.endsWith('index')
    return { params: { slug: isFolderIndex ? `${entry.slug}/index` : entry.slug }, props: { entry } }
  })
}

export const GET: APIRoute = ({ props }) => {
  const { entry } = props as { entry: CollectionEntry<'docs'> }
  const locale = LOCALES.find((l) => entry.slug === l || entry.slug.startsWith(`${l}/`))
  const markdown = mdxToMarkdown(entry.body, entry.data.title, entry.data.description, locale)
  return new Response(markdown, { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } })
}
