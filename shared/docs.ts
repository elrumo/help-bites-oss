// The public documentation: which of the repository's docs/*.md are published
// at /docs, and where a link inside one of them should go. Everything else in
// docs/ (the security analysis, the hosted service's runbook, notes written for
// contributors) stays in the repository and is linked to on GitHub when a
// published page mentions it.

export const REPO_URL = 'https://github.com/elrumo/help-bites-oss'
/** The repository's front page: what HelpBites is and how to run it. */
export const README_URL = `${REPO_URL}#readme`
/** The published community image (docs/RELEASING.md). */
export const DOCKER_HUB_URL = 'https://hub.docker.com/r/elrumo/helpbites'
const BRANCH = 'main'

export const DOC_GROUPS = ['Get started', 'Guides', 'Contribute'] as const
export type DocGroup = typeof DOC_GROUPS[number]

export interface DocPage {
  /** The URL: /docs/<slug>. */
  slug: string
  /** The sidebar label and the page heading (the file's own # heading is replaced by it). */
  title: string
  description: string
  group: DocGroup
  /** Under docs/. */
  file: string
}

// Order is the sidebar's and the previous / next links'. Add a guide here and it
// is rendered, listed, prerendered and link-checked (tests/docs.test.ts).
export const DOCS: readonly DocPage[] = [
  {
    slug: 'getting-started',
    title: 'Getting started',
    description: 'From nothing to a working support inbox, feedback board and changelog in about ten minutes: install, first operator, first project, the widget on your site. HelpBites is in beta.',
    group: 'Get started',
    file: 'GETTING-STARTED.md'
  },
  {
    slug: 'self-host',
    title: 'Self-hosting',
    description: 'Run HelpBites on your own servers with Docker Compose or Dokploy: the services, every environment variable, backups and upgrades.',
    group: 'Get started',
    file: 'DEPLOYMENT.md'
  },
  {
    slug: 'setup',
    title: 'Setting things up',
    description: 'Switch on AI, email, inbound email, GitHub, storage, search, error tracking, revenue, custom domains and push: what you need, what to click and how to tell it worked.',
    group: 'Get started',
    file: 'SETUP.md'
  },
  {
    slug: 'connect',
    title: 'Connect your app',
    description: 'Create a project, sign an identity token for the user who is signed in, and put the chat on your page or build your own on the API.',
    group: 'Get started',
    file: 'CONNECTING.md'
  },
  {
    slug: 'support',
    title: 'The conversation panel',
    description: 'Everything about the customer beside a conversation: plan and MRR, past conversations, linked feedback, saved replies, FAQ suggestions, AI drafts and saving an answer as an FAQ.',
    group: 'Guides',
    file: 'SUPPORT.md'
  },
  {
    slug: 'feedback',
    title: 'Feedback and roadmap',
    description: 'A public feedback page per project with posts, votes, comments, a roadmap and a changelog, and a private planning board behind it: drop it into your site or build on the API.',
    group: 'Guides',
    file: 'FEEDBACK.md'
  },
  {
    slug: 'events',
    title: 'Events and webhooks',
    description: 'Every change in a project is an event: receive the ones you pick on your own server as signed webhooks, or start a sequence from one.',
    group: 'Guides',
    file: 'EVENTS.md'
  },
  {
    slug: 'flags',
    title: 'Feature flags',
    description: 'Turn parts of your app on and off from the panel without a deploy, for everyone, for your admins or for a list.',
    group: 'Guides',
    file: 'FLAGS.md'
  },
  {
    slug: 'transfer',
    title: 'Moving between instances',
    description: 'Export a workspace or one project and import it into another HelpBites, from a file or straight from the other instance: self-hosted to cloud and back.',
    group: 'Guides',
    file: 'TRANSFER.md'
  },
  {
    slug: 'legal',
    title: 'Legal documents',
    description: 'Host your privacy policy, terms, cookie and refund policies on HelpBites: build them from reviewed clauses or with AI, check them against the rules, and link to a styled public page.',
    group: 'Guides',
    file: 'LEGAL.md'
  },
  {
    slug: 'onboarding',
    title: 'Onboarding',
    description: 'Write welcome screens in the panel and show them once in your web or Swift app, from a copy your app keeps, so they still show when HelpBites is unreachable.',
    group: 'Guides',
    file: 'ONBOARDING.md'
  },
  {
    slug: 'pricing',
    title: 'Pricing tables',
    description: 'Plan cards, paywalls and comparison tables for your site, your Swift app and your onboarding, with prices and checkout from Stripe, currencies, translations, A/B tests and AI suggestions.',
    group: 'Guides',
    file: 'PRICING.md'
  },
  {
    slug: 'push',
    title: 'App push notifications',
    description: 'Send push notifications to your iPhone, iPad and Mac app with your own APNs key: register installs from the app, send to all, a platform, some versions or test installs, now or later, and see who opened each one.',
    group: 'Guides',
    file: 'PUSH.md'
  },
  {
    slug: 'forms',
    title: 'Lead forms',
    description: 'Waitlists, "notify me" boxes, interest forms and questionnaires on your site, in your app or on a hosted page: every sign-up becomes a contact, with double opt-in, a welcome email and a sequence, and every questionnaire answer a response to add up.',
    group: 'Guides',
    file: 'FORMS.md'
  },
  {
    slug: 'languages',
    title: 'Languages and AI translation',
    description: 'Show onboarding, legal pages and emails in your users\' language: add languages, translate with AI or by hand, and pick one with a locale from your web app, Swift app or the API.',
    group: 'Guides',
    file: 'LANGUAGES.md'
  },
  {
    slug: 'brand',
    title: 'Brand kit',
    description: 'Keep logos, icons, screenshots, colours, fonts and guidelines in one place, and share them on a public press page, an embed for your site, or the API.',
    group: 'Guides',
    file: 'BRAND.md'
  },
  {
    slug: 'style',
    title: 'Project style',
    description: 'One style for the whole project (logo and icon, light and dark colours, corners, shadow, font) that the changelog page and your other styled features share, with the API and a SwiftUI snippet.',
    group: 'Guides',
    file: 'STYLE.md'
  },
  {
    slug: 'hub',
    title: 'Public hub and one-tag loader',
    description: 'One public page per project, a Home tab in the chat widget and a single script tag that adds the chat, feedback, changelog and onboarding. Web and Swift snippets.',
    group: 'Guides',
    file: 'HUB.md'
  },
  {
    slug: 'custom-domains',
    title: 'Custom domains',
    description: 'Serve a project\'s feedback board, changelog, blog and hub on your own domain or subdomain: the DNS records, certificates and the API.',
    group: 'Guides',
    file: 'CUSTOM-DOMAINS.md'
  },
  {
    slug: 'inbound-email',
    title: 'Inbound email',
    description: 'Give a project an address such as support@yourdomain.com: mail to it becomes a conversation, and replies go back by email, threaded.',
    group: 'Guides',
    file: 'INBOUND-EMAIL.md'
  },
  {
    slug: 'blog',
    title: 'Blog and newsletter',
    description: 'Write posts in a rich editor and publish them on a hosted blog, in your own site, by RSS and in your subscribers\' inboxes, with reactions and comments.',
    group: 'Guides',
    file: 'BLOG.md'
  },
  {
    slug: 'pages',
    title: 'Pages and headless CMS',
    description: 'Design landing pages in a visual editor and host them, or read the same copy, images and components from your Vue, JavaScript or Swift app. An assistant writes pages, copy and components.',
    group: 'Guides',
    file: 'PAGES.md'
  },
  {
    slug: 'mcp',
    title: 'AI assistants (MCP)',
    description: 'Connect Claude, ChatGPT, Cursor or any MCP client to your workspace to read the inbox, draft replies, triage feedback and write changelog entries, signed in with your browser or an API key.',
    group: 'Guides',
    file: 'MCP.md'
  },
  {
    slug: 'revenue',
    title: 'Revenue',
    description: 'See revenue, MRR and subscribers from Stripe, RevenueCat, the App Store, Paddle and Lemon Squeezy, or send your own payments to the API.',
    group: 'Guides',
    file: 'REVENUE.md'
  },
  {
    slug: 'errors',
    title: 'Error tracking',
    description: 'Connect GlitchTip or Bugsink to browse errors, get alert emails when one spikes, and fix them with AI that reads your GitHub repos.',
    group: 'Guides',
    file: 'ERRORS.md'
  },
  {
    slug: 'github',
    title: 'GitHub connection',
    description: 'Register the GitHub App once, with screenshots of every step, and let projects read their repos for AI error notes, legal suggestions, changelog drafts and #12 links.',
    group: 'Guides',
    file: 'GITHUB.md'
  },
  {
    slug: 'ssr',
    title: 'Server rendering and caching',
    description: 'Render the embeds and API reads on your server when HelpBites answers fast, fall back to a skeleton and the browser when it does not, and self-host and cache the scripts.',
    group: 'Guides',
    file: 'SSR.md'
  },
  {
    slug: 'development',
    title: 'Development',
    description: 'Run HelpBites from source, find your way around the code, add a feature the way the project expects and ship the native app.',
    group: 'Contribute',
    file: 'DEVELOPMENT.md'
  }
]

export const docBySlug = (slug: string) => DOCS.find(doc => doc.slug === slug)
export const docByFile = (file: string) => DOCS.find(doc => doc.file === file)
export const docPath = (doc: DocPage) => `/docs/${doc.slug}`
/** The same guide as plain Markdown (server/middleware/docsMarkdown.ts). */
export const docMarkdownPath = (doc: DocPage) => `${docPath(doc)}.md`
/** The list of guides as Markdown; /llms.txt is the same list with absolute links. */
export const DOCS_INDEX_MARKDOWN = '/docs.md'

/** What a request path asks for: a guide's Markdown, the index's, or neither (null: not ours). */
export function markdownRequest(path: string): DocPage | 'index' | null {
  const match = /^\/docs(?:\/([a-z0-9-]+))?\.md$/.exec(path.split('?')[0]!)
  if (!match) return null
  return match[1] ? docBySlug(match[1]) ?? null : 'index'
}
export const docEditUrl = (doc: DocPage) => `${REPO_URL}/edit/${BRANCH}/docs/${doc.file}`

export interface ResolvedLink {
  href: string
  /** Leaves the site: opens in a new tab. */
  external: boolean
}

/**
 * Where a link written in one of the docs/*.md files goes on the site. The
 * markdown is also read on GitHub, so its links are paths relative to docs/: a
 * published guide links to its page here, and any other file in the repository
 * (a folder too) to its place on GitHub.
 */
export function resolveDocLink(href: string): ResolvedLink {
  if (href.startsWith('#')) return { href, external: false }
  if (/^[a-z][a-z0-9+.-]*:/i.test(href)) {
    // mailto: and the like stay as written; only web links open a new tab.
    return { href, external: /^https?:/i.test(href) }
  }

  const [pathPart = '', fragment = ''] = href.split('#') as [string, string?]
  const hash = fragment ? `#${fragment}` : ''
  // docs/X.md, ./X.md and X.md are all the same file; ../a/b is repo-relative.
  const segments: string[] = ['docs']
  for (const part of pathPart.split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') segments.pop()
    else segments.push(part)
  }
  const repoPath = segments.join('/')

  const published = DOCS.find(doc => repoPath === `docs/${doc.file}`)
  if (published) return { href: docPath(published) + hash, external: false }

  const kind = pathPart.endsWith('/') ? 'tree' : 'blob'
  return { href: `${REPO_URL}/${kind}/${BRANCH}/${repoPath}${hash}`, external: true }
}
