import type { DocPage } from '#shared/docs'
import { docMarkdown, renderDoc, type RenderedDoc } from './docsRender'
import blog from '../../docs/BLOG.md'
import brand from '../../docs/BRAND.md'
import connecting from '../../docs/CONNECTING.md'
import customDomains from '../../docs/CUSTOM-DOMAINS.md'
import deployment from '../../docs/DEPLOYMENT.md'
import development from '../../docs/DEVELOPMENT.md'
import errors from '../../docs/ERRORS.md'
import feedback from '../../docs/FEEDBACK.md'
import events from '../../docs/EVENTS.md'
import flags from '../../docs/FLAGS.md'
import forms from '../../docs/FORMS.md'
import gettingStarted from '../../docs/GETTING-STARTED.md'
import github from '../../docs/GITHUB.md'
import hub from '../../docs/HUB.md'
import inboundEmail from '../../docs/INBOUND-EMAIL.md'
import languages from '../../docs/LANGUAGES.md'
import legal from '../../docs/LEGAL.md'
import mcp from '../../docs/MCP.md'
import onboarding from '../../docs/ONBOARDING.md'
import pages from '../../docs/PAGES.md'
import ssr from '../../docs/SSR.md'
import style from '../../docs/STYLE.md'
import support from '../../docs/SUPPORT.md'
import pricing from '../../docs/PRICING.md'
import push from '../../docs/PUSH.md'
import revenue from '../../docs/REVENUE.md'
import setup from '../../docs/SETUP.md'
import transfer from '../../docs/TRANSFER.md'

// The text of each published guide, bundled into the server at build time (the
// image ships .output only, never docs/). One import per entry in
// shared/docs.ts; tests/docs.test.ts fails if one is missing.
const SOURCES: Record<string, string> = {
  'BLOG.md': blog,
  'BRAND.md': brand,
  'CONNECTING.md': connecting,
  'CUSTOM-DOMAINS.md': customDomains,
  'DEPLOYMENT.md': deployment,
  'DEVELOPMENT.md': development,
  'ERRORS.md': errors,
  'FEEDBACK.md': feedback,
  'EVENTS.md': events,
  'FLAGS.md': flags,
  'FORMS.md': forms,
  'GETTING-STARTED.md': gettingStarted,
  'GITHUB.md': github,
  'HUB.md': hub,
  'INBOUND-EMAIL.md': inboundEmail,
  'LANGUAGES.md': languages,
  'LEGAL.md': legal,
  'MCP.md': mcp,
  'ONBOARDING.md': onboarding,
  'PAGES.md': pages,
  'SSR.md': ssr,
  'STYLE.md': style,
  'SUPPORT.md': support,
  'PRICING.md': pricing,
  'PUSH.md': push,
  'REVENUE.md': revenue,
  'SETUP.md': setup,
  'TRANSFER.md': transfer
}

const rendered = new Map<string, Promise<RenderedDoc>>()

function sourceOf(doc: DocPage) {
  const source = SOURCES[doc.file]
  if (source === undefined) throw new Error(`docs/${doc.file} is published but not imported in server/utils/docsSource.ts`)
  return source
}

/** A published guide as HTML. Rendered once per process; the text never changes while it runs. */
export function renderPublishedDoc(doc: DocPage): Promise<RenderedDoc> {
  let page = rendered.get(doc.slug)
  if (!page) {
    page = renderDoc(sourceOf(doc))
    rendered.set(doc.slug, page)
  }
  return page
}

/** A published guide as Markdown: /docs/<slug>.md and the page's Copy MD button. */
export const publishedDocMarkdown = (doc: DocPage) => docMarkdown(sourceOf(doc), doc)
