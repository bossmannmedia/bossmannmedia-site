# BossmannMedia website

A responsive news website with a private newsroom dashboard at `/admin/`.

## Publish a story

1. Go to `bossmannmedia.org/admin/` and log in.
2. Choose **New article**, write it, add a photo and pick a category.
3. **Save draft** keeps it private. **Preview** shows how it will look. **Publish** puts it on the homepage, its category page and the search.

- **Publication date** is in Nigerian time. A future date schedules the article, which then appears within a few minutes of that time.
- **Featured story** places it first on the homepage. The newest featured story takes the large slot.
- **Also publish to Facebook** posts the article on the BossmannMedia Page. It is off unless you choose it. See [The Facebook Page](#the-facebook-page).
- **Unpublish** takes an article off the website and keeps it as a draft. **Delete** removes it and its uploaded photos for good.

## The administrator account

There is one administrator account. Netlify Identity keeps its password, hashed with bcrypt, and public sign-up is closed.

- **First time:** open `/admin/` and enter the setup code stored in the `ADMIN_SETUP_CODE` environment variable (at least 12 characters), an email address and a password.
- **Forgot your password?** sends a reset link by email. It works once and for 24 hours, and only one email is sent every 15 minutes. The link always opens `bossmannmedia.org`.
- **Locked out?** on the login page sets a new password with the setup code, even if email does not work. It also repairs an account that lost its administrator access.

Keep `ADMIN_SETUP_CODE`, because it is the way back in. Anyone who has it and knows the administrator's email address can take over the account, so store it like a password. After changing it, deploy again. To switch this route off, delete the variable and deploy again.

A login ends after 7 days without use, or after 30 days at most. Repeated wrong passwords or setup codes are blocked for 15 minutes.

## The Facebook Page

**Facebook** in the newsroom menu checks the connection to the BossmannMedia Page and lists anything missing.

### Posting an article

Choose **Also publish to Facebook** in the editor, then publish. The post has the headline, the summary and the link, and Facebook adds a card with the featured image from the article page. To post an article that is already on the website, choose the box and then **Update article**.

- Drafts are never posted. A scheduled article is posted within about ten minutes of appearing on the website, by `netlify/functions/facebook-scheduled.mts`.
- The editor and the article list show **Published on website**, **Published on Facebook** or **Facebook publishing failed**. "Published on Facebook" appears only after Facebook has returned the number of the post.
- A Facebook failure never affects the article on the website. **Try Facebook again** sends it again. If an earlier try got no clear answer, the Page is searched for the article first, so it is not posted twice.
- An article is posted once. Editing, unpublishing or deleting it does not change the post on Facebook.
- Deploy previews never post anything.

### The connection

It needs two environment variables, both from **App settings → Basic** on developers.facebook.com. Deploy again after changing them.

- `FACEBOOK_APP_ID` — the number of the Meta app
- `FACEBOOK_APP_SECRET` — its secret, stored as a secret value

To connect the Page, follow the steps under **Connect the Page**. You paste a fresh user token from Meta's Graph API Explorer with `pages_manage_posts`, `pages_read_engagement` and `pages_show_list`. The server exchanges it for a Page token without an end date, checks it, and stores it encrypted in Netlify Blobs. The pasted token is not kept.

Connect again when the page reports a problem. That happens after the Facebook password changes, the app is removed or the App Secret changes, and when Meta's data access date passes.

`FACEBOOK_PAGE_ACCESS_TOKEN` is only used while there is no saved connection. If it holds a token that still works, opening **Facebook** in the newsroom exchanges it for a lasting one. Once the Page is connected, the variable is ignored and can be deleted.

Only `site/facebook.ts` reads these values, on the server. `site/sharing.ts` decides when an article is posted, and the `facebook_posts` table remembers the result.

## How it works

- `db/schema.ts` and `netlify/database/migrations` — the articles, their Facebook posts, logins and login attempts in Netlify Database. After changing the schema, run `npx drizzle-kit generate --name describe_the_change`.
- `netlify/functions` — the public pages, search, photos and the dashboard's API
- `site` — page templates, categories, article queries, login checks and HTML cleaning. The homepage sections are in `site/pages.ts`.
- `admin` — the dashboard
- `styles.css`, `script.js`, `search.js` — the public site's design and scripts
- `build.mjs` — prepares the dashboard, search page and static files

Uploaded photos are kept in Netlify Blobs. Deploy previews use a copy of the articles and a separate photo store, so trying things there does not change the live site.

## Run it on your computer

With Node.js 22 and the Netlify CLI installed, run `npm install`, `npm run build`, then `netlify dev`. In a second terminal, run `netlify db migrations apply` to create the local articles. Logging in only works on a deployed site.
